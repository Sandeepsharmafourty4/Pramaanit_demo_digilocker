import type { ApiError } from "./types";

export type HandoffView = {
  handoffId: string;
  source: "mock" | "manual" | "digilocker";
  requestId: string;
  requirementId: string;
  documentTypeCode: string;
  requirementName: string;
  issuedName: string;
  issuedDoctype: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  match: "match" | "mismatch" | "unknown";
  ready: boolean;
  mockFile: boolean;
};

export type SubmissionView = {
  submissionId: string;
  uploadSessionId: string;
  requestId: string;
  requirementId: string;
  slotIndex: number;
  status: "PENDING_REVIEW";
  integration: "mock" | "pramaanit_local_test";
  pramaanitLiveSubmission: boolean;
  productionIntegrationAvailable: false;
  label: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  documentTypeCode: string;
  requirementName: string;
  issuedName: string;
  source: string;
  steps: string[];
};

type HandoffInput = {
  source: "mock" | "manual" | "digilocker";
  requestId: string;
  requirementId: string;
  documentTypeCode: string;
  requirementName: string;
  issuedName?: string;
  issuedDoctype?: string;
  fileName: string;
  mimeType: string;
  documentId?: string;
};

async function parseEnvelope<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => null)) as {
    success?: boolean;
    data?: T;
    error?: { message?: string; code?: string };
  } | null;
  if (!response.ok || !payload?.success) {
    const error = new Error(
      payload?.error?.message || `Request failed (${response.status})`,
    ) as ApiError;
    error.status = response.status;
    error.code = payload?.error?.code || "request_failed";
    throw error;
  }
  return payload.data as T;
}

export async function createDocumentHandoff(input: HandoffInput): Promise<HandoffView> {
  const response = await fetch("/api/pramaanit/handoff", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  });
  return parseEnvelope<HandoffView>(response);
}

export async function putDocumentBytes(
  handoffId: string,
  body: Blob,
  mimeType: string,
): Promise<HandoffView> {
  const response = await fetch(
    `/api/pramaanit/handoff/bytes?handoffId=${encodeURIComponent(handoffId)}`,
    {
      method: "PUT",
      headers: {
        Accept: "application/json",
        "Content-Type": mimeType,
      },
      body,
    },
  );
  return parseEnvelope<HandoffView>(response);
}

export async function fetchDocumentHandoff(handoffId: string): Promise<HandoffView> {
  const response = await fetch(
    `/api/pramaanit/handoff?handoffId=${encodeURIComponent(handoffId)}`,
    { headers: { Accept: "application/json" } },
  );
  return parseEnvelope<HandoffView>(response);
}

export function handoffFileUrl(handoffId: string): string {
  return `/api/pramaanit/handoff/file?handoffId=${encodeURIComponent(handoffId)}`;
}

/** Always mock unless a caller explicitly passes mode. The student UI does not. */
export async function submitStudentDocument(input: {
  handoffId: string;
  slotIndex?: number;
  idempotencyKey: string;
}): Promise<SubmissionView> {
  const response = await fetch("/api/pramaanit/submissions", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "Idempotency-Key": input.idempotencyKey,
    },
    body: JSON.stringify({
      handoffId: input.handoffId,
      slotIndex: input.slotIndex ?? 0,
    }),
  });
  return parseEnvelope<SubmissionView>(response);
}
