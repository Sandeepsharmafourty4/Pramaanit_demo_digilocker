import type { ApiError } from "./types";

const JSON_HEADERS = {
  Accept: "application/json",
  "Content-Type": "application/json",
};

/**
 * Browser → Next DigiLocker proxy headers.
 * Ownership proofs only — never send POC_API_ACCESS_TOKEN or Decentro secrets.
 */
function digilockerHeaders(
  ownership?: { pocSessionId: string; ownershipToken: string },
): Record<string, string> {
  const headers: Record<string, string> = {
    ...JSON_HEADERS,
  };
  if (ownership) {
    headers["X-Poc-Session-Id"] = ownership.pocSessionId;
    headers["X-Poc-Ownership-Token"] = ownership.ownershipToken;
  }
  return headers;
}

async function parseJson(response: Response): Promise<unknown> {
  const payload = (await response.json().catch(() => null)) as {
    error?: {
      message?: string;
      code?: string;
      details?: {
        responseKey?: string;
        responseCode?: string;
        message?: string;
      };
    };
    message?: string;
  } | null;

  if (!response.ok) {
    const vendorKey = payload?.error?.details?.responseKey;
    const vendorMessage =
      payload?.error?.details?.message || payload?.error?.message;
    const message =
      vendorMessage ||
      payload?.message ||
      `Request failed (${response.status})`;
    const error = new Error(
      vendorKey ? `${message} (${vendorKey})` : message,
    ) as ApiError;
    error.status = response.status;
    error.code =
      vendorKey || payload?.error?.code || "request_failed";
    throw error;
  }

  return payload;
}

/* ---------- Mock stack (direct rewrite to API; unauthenticated demo) ---------- */

export async function fetchMockSession() {
  const response = await fetch("/api/mock/session", {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({
      consent: true,
      consentPurpose: "for document retrieval poc only",
    }),
  });
  return parseJson(response) as Promise<{
    success: boolean;
    data: { sessionId: string };
  }>;
}

export async function fetchMockIssuedDocuments(
  sessionId: string,
  options: { forceEmpty?: boolean } = {},
) {
  const response = await fetch("/api/mock/issued-documents", {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({
      sessionId,
      consent: true,
      forceEmpty: Boolean(options.forceEmpty),
    }),
  });
  return parseJson(response) as Promise<{
    success: boolean;
    data: { documents: Array<Record<string, unknown>> };
  }>;
}

export async function fetchMockDownload(sessionId: string, documentId: string) {
  const response = await fetch("/api/mock/download", {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({
      sessionId,
      documentId,
      consent: true,
    }),
  });
  return parseJson(response) as Promise<{
    success: boolean;
    data: {
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      note: string;
    };
  }>;
}

/* ---------- DigiLocker API stack (via Next server proxy) ---------- */

export type DigilockerOwnership = {
  pocSessionId: string;
  ownershipToken: string;
};

export async function fetchDigilockerHealth() {
  const response = await fetch("/api/digilocker/health", {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  return parseJson(response) as Promise<{
    success: boolean;
    data: {
      liveApiCallsEnabled?: boolean;
      integrationClaim?: string;
    };
  }>;
}

export async function initiateDigilockerSession(input: {
  consent: boolean;
  consentPurpose: string;
  referenceId: string;
  abstractAccessToken?: boolean;
}) {
  if (input.consent !== true) {
    const error = new Error("Explicit user consent is required") as ApiError;
    error.code = "consent_required";
    error.status = 400;
    throw error;
  }

  const response = await fetch("/api/digilocker/session", {
    method: "POST",
    headers: digilockerHeaders(),
    body: JSON.stringify({
      consent: true,
      consentPurpose: input.consentPurpose,
      referenceId: input.referenceId,
      abstractAccessToken: input.abstractAccessToken ?? true,
    }),
  });
  return parseJson(response) as Promise<{
    success: boolean;
    data: {
      initialDecentroTransactionId?: string;
      decentroTxnId?: string;
      authorizationUrl?: string;
      pocSessionId?: string;
      ownershipToken?: string;
      flowExpiresAt?: string;
    };
  }>;
}

export async function fetchDigilockerCallbackIntake(
  search = "",
  ownership: DigilockerOwnership,
) {
  const query = search.startsWith("?") ? search : search ? `?${search}` : "";
  const response = await fetch(`/api/digilocker/callback${query}`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      ...digilockerHeaders(ownership),
    },
  });
  return parseJson(response) as Promise<{
    success: boolean;
    data: {
      queryKeys?: string[];
      note?: string;
      nextStep?: string;
      liveDecentroCallsEnabled?: boolean;
      digilockerCodeExtracted?: boolean;
      callbackCodeMappingConfigured?: boolean;
      flow?: {
        accessPath?: "abstract" | "explicit_token";
        status?: string;
        accessTokenExchanged?: boolean;
        abstractPathStagingClaim?: "UNKNOWN" | null;
      };
    };
  }>;
}

/**
 * Explicit-token path: exchange via server sealed digilocker_code when mapping
 * extracted one. Browser must not send authorization codes.
 */
export async function exchangeDigilockerAccessToken(input: {
  consent: boolean;
  consentPurpose: string;
  referenceId: string;
  initialDecentroTransactionId: string;
  ownership: DigilockerOwnership;
}) {
  if (input.consent !== true) {
    const error = new Error("Explicit user consent is required") as ApiError;
    error.code = "consent_required";
    error.status = 400;
    throw error;
  }

  const response = await fetch("/api/digilocker/access-token", {
    method: "POST",
    headers: digilockerHeaders(input.ownership),
    body: JSON.stringify({
      consent: true,
      consentPurpose: input.consentPurpose,
      referenceId: input.referenceId,
      initialDecentroTransactionId: input.initialDecentroTransactionId,
      pocSessionId: input.ownership.pocSessionId,
      ownershipToken: input.ownership.ownershipToken,
    }),
  });
  return parseJson(response) as Promise<{
    success: boolean;
    data: {
      decentroTxnId?: string;
      status?: string;
      responseCode?: string;
      responseKey?: string;
      message?: string;
      note?: string;
      flow?: {
        accessPath?: "abstract" | "explicit_token";
        status?: string;
        accessTokenExchanged?: boolean;
      };
    };
  }>;
}

export async function fetchDigilockerIssuedDocuments(input: {
  consent: boolean;
  consentPurpose: string;
  referenceId: string;
  initialDecentroTransactionId: string;
  ownership: DigilockerOwnership;
}) {
  if (input.consent !== true) {
    const error = new Error("Explicit user consent is required") as ApiError;
    error.code = "consent_required";
    error.status = 400;
    throw error;
  }

  const response = await fetch("/api/digilocker/issued-documents", {
    method: "POST",
    headers: digilockerHeaders(input.ownership),
    body: JSON.stringify({
      consent: true,
      consentPurpose: input.consentPurpose,
      referenceId: input.referenceId,
      initialDecentroTransactionId: input.initialDecentroTransactionId,
      pocSessionId: input.ownership.pocSessionId,
      ownershipToken: input.ownership.ownershipToken,
    }),
  });
  return parseJson(response) as Promise<{
    success: boolean;
    data: { documents: Array<Record<string, unknown>> };
  }>;
}

export async function downloadDigilockerDocument(input: {
  consent: boolean;
  consentPurpose: string;
  referenceId: string;
  initialDecentroTransactionId: string;
  fileUrn: string;
  ownership: DigilockerOwnership;
}) {
  if (input.consent !== true) {
    const error = new Error("Explicit user consent is required") as ApiError;
    error.code = "consent_required";
    error.status = 400;
    throw error;
  }

  const response = await fetch("/api/digilocker/download", {
    method: "POST",
    headers: digilockerHeaders(input.ownership),
    body: JSON.stringify({
      consent: true,
      consentPurpose: input.consentPurpose,
      referenceId: input.referenceId,
      initialDecentroTransactionId: input.initialDecentroTransactionId,
      fileUrn: input.fileUrn,
      pocSessionId: input.ownership.pocSessionId,
      ownershipToken: input.ownership.ownershipToken,
    }),
  });
  return parseJson(response) as Promise<{
    success: boolean;
    data: {
      fileUrn?: string;
      byteLength?: number;
      note?: string;
    };
  }>;
}

/* ---------- Atomic UIStreams (via Next DigiLocker proxy) ---------- */

export async function initiateUistreamsSession(input: {
  consent: boolean;
  purpose: string;
  /** Explicit Decentro uistream — ignored when requirement fields are sent. */
  uistream?: string;
  requirementId?: string;
  documentTypeCode?: string;
  requirementName?: string;
}) {
  if (input.consent !== true) {
    const error = new Error("Explicit user consent is required") as ApiError;
    error.code = "consent_required";
    error.status = 400;
    throw error;
  }

  const response = await fetch("/api/digilocker/uistreams/session", {
    method: "POST",
    headers: digilockerHeaders(),
    body: JSON.stringify({
      consent: true,
      purpose: input.purpose,
      uistream: input.uistream,
      requirementId: input.requirementId,
      documentTypeCode: input.documentTypeCode,
      requirementName: input.requirementName,
    }),
  });
  return parseJson(response) as Promise<{
    success: boolean;
    data: {
      initialDecentroTransactionId?: string;
      decentroTxnId?: string;
      referenceId?: string;
      url?: string;
      pocSessionId?: string;
      ownershipToken?: string;
      flowExpiresAt?: string;
      response_key?: string;
      responseKey?: string;
      uistream?: string;
      uistreamSource?: string;
      requirementId?: string | null;
      documentTypeCode?: string | null;
      requirementName?: string | null;
    };
  }>;
}

export async function fetchUistreamsStatus(ownership: DigilockerOwnership) {
  // Ownership travels in headers only — never put ownershipToken in the query string.
  const response = await fetch(`/api/digilocker/uistreams/status`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      ...digilockerHeaders(ownership),
    },
  });
  return parseJson(response) as Promise<{
    success: boolean;
    data: {
      flow?: {
        status?: string;
        lastResponseKey?: string;
        lastCallbackMessage?: string;
        lastOutcome?: string;
        documentCount?: number;
      };
      documents?: Array<Record<string, unknown>>;
    };
  }>;
}

function fileNameFromContentDisposition(
  header: string | null,
  fallback: string,
): string {
  if (!header) return fallback;
  const utfMatch = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utfMatch?.[1]) {
    try {
      return decodeURIComponent(utfMatch[1].trim());
    } catch {
      /* fall through */
    }
  }
  const plain = /filename="([^"]+)"/i.exec(header);
  if (plain?.[1]) return plain[1];
  const bare = /filename=([^;]+)/i.exec(header);
  if (bare?.[1]) return bare[1].trim().replace(/^"|"$/g, "");
  return fallback;
}

/** Trigger a browser save dialog for an in-memory Blob (no Base64 in the DOM). */
export function saveBlobToDisk(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function downloadUistreamsDocument(input: {
  consent: boolean;
  documentId: string;
  kind?: string;
  ownership: DigilockerOwnership;
}) {
  if (input.consent !== true) {
    const error = new Error("Explicit user consent is required") as ApiError;
    error.code = "consent_required";
    error.status = 400;
    throw error;
  }

  const response = await fetch("/api/digilocker/uistreams/download", {
    method: "POST",
    headers: {
      ...digilockerHeaders(input.ownership),
      Accept: "application/pdf, application/octet-stream, application/json",
    },
    body: JSON.stringify({
      consent: true,
      documentId: input.documentId,
      kind: input.kind,
      pocSessionId: input.ownership.pocSessionId,
      ownershipToken: input.ownership.ownershipToken,
    }),
  });

  const contentType = response.headers.get("content-type") || "";
  if (!response.ok) {
    // Error envelopes remain JSON from the API.
    await parseJson(response);
    const error = new Error(
      `UIStreams download failed (${response.status})`,
    ) as ApiError;
    error.status = response.status;
    error.code = "request_failed";
    throw error;
  }

  if (/application\/json/i.test(contentType)) {
    // Legacy/metadata path — should not occur for successful PDF downloads.
    return parseJson(response) as Promise<{
      success: boolean;
      data: {
        documentId?: string;
        byteLength?: number;
        fileName?: string;
        mimeType?: string;
        note?: string;
      };
    }>;
  }

  const blob = await response.blob();
  const fileName = fileNameFromContentDisposition(
    response.headers.get("content-disposition"),
    "document.pdf",
  );
  return {
    success: true,
    data: {
      blob,
      fileName,
      mimeType: contentType.split(";")[0]?.trim() || "application/pdf",
      byteLength: blob.size,
    },
  };
}
