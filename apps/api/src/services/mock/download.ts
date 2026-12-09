import { AppError } from "../../errors.js";
import { requireExplicitConsent } from "../digilocker/consent.js";
import { getMockIssuedDocument } from "./issuedDocuments.js";

export type MockDownloadResult = {
  mode: "mock";
  sessionId: string;
  documentId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uri: string;
  note: string;
  liveDecentroCallsEnabled: false;
};

/**
 * Independent mock download metadata — no Decentro bytes.
 */
export function createMockDownload(input: {
  sessionId: string;
  documentId: string;
  consent: unknown;
}): MockDownloadResult {
  requireExplicitConsent(input.consent);

  const sessionId = input.sessionId.trim();
  const documentId = input.documentId.trim();

  if (!sessionId || !documentId) {
    throw new AppError("Missing sessionId or documentId", {
      statusCode: 400,
      code: "validation_error",
    });
  }

  const document = getMockIssuedDocument(documentId);
  if (!document) {
    throw new AppError("Mock document not found", {
      statusCode: 404,
      code: "not_found",
    });
  }

  return {
    mode: "mock",
    sessionId,
    documentId: document.id,
    fileName: `${slugify(document.name)}.pdf`,
    mimeType: document.mime[0] || "application/pdf",
    sizeBytes: 24576,
    uri: document.uri,
    note: "MOCK download metadata only. No Decentro file bytes returned.",
    liveDecentroCallsEnabled: false,
  };
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}
