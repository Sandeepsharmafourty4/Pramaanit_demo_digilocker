import { createHash, randomUUID } from "node:crypto";

/**
 * Extract safe document list metadata from UIStreams callback `data`.
 * Never returns Base64 payloads or identity field values to callers.
 * Official examples nest documents under keys such as EAADHAAR, PAN, ISSUED_FILES,
 * DIGILOCKER_DRIVING_LICENSE (DigiLocker UIStreams guide).
 */

export type UistreamsDocumentSummary = {
  id: string;
  sourceKey: string;
  name: string;
  doctype: string;
  issuer: string;
  uri?: string;
  mime: string[];
  hasFilePayload: boolean;
  payloadKinds: string[];
  estimatedEncodedChars?: number;
  itemStatus?: string;
  itemMessage?: string;
};

export type UistreamsSealedFile = {
  documentId: string;
  sourceKey: string;
  kind: string;
  mimeType: string;
  fileName: string;
  base64: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function estimateBase64Chars(value: unknown): number | undefined {
  return typeof value === "string" && value.length > 0 ? value.length : undefined;
}

function pushSealed(
  sealed: UistreamsSealedFile[],
  input: {
    documentId: string;
    sourceKey: string;
    kind: string;
    mimeType: string;
    fileName: string;
    base64: unknown;
  },
): void {
  if (typeof input.base64 !== "string" || input.base64.length === 0) {
    return;
  }
  sealed.push({
    documentId: input.documentId,
    sourceKey: input.sourceKey,
    kind: input.kind,
    mimeType: input.mimeType,
    fileName: input.fileName,
    base64: input.base64,
  });
}

function summarizeIssuedFiles(
  sourceKey: string,
  value: unknown,
  sealed: UistreamsSealedFile[],
): UistreamsDocumentSummary[] {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    return [];
  }
  const out: UistreamsDocumentSummary[] = [];
  for (const item of value.items) {
    if (!isRecord(item)) {
      continue;
    }
    const id = randomUUID();
    const name =
      (typeof item.name === "string" && item.name) ||
      (typeof item.description === "string" && item.description) ||
      "Issued file";
    const doctype =
      (typeof item.doctype === "string" && item.doctype) ||
      (typeof item.type === "string" && item.type) ||
      "file";
    const issuer =
      (typeof item.issuer === "string" && item.issuer) ||
      (typeof item.issuerid === "string" && item.issuerid) ||
      "";
    const mime = Array.isArray(item.mime)
      ? item.mime.filter((m): m is string => typeof m === "string")
      : [];
    out.push({
      id,
      sourceKey,
      name,
      doctype,
      issuer,
      uri: typeof item.uri === "string" ? item.uri : undefined,
      mime,
      hasFilePayload: false,
      payloadKinds: [],
    });
    void sealed;
  }
  return out;
}

function summarizeMediaDocument(
  sourceKey: string,
  value: unknown,
  sealed: UistreamsSealedFile[],
): UistreamsDocumentSummary | null {
  if (!isRecord(value)) {
    return null;
  }

  // Nested DigiLocker download envelope: { data: { pdf, image, xml }, ... }
  const nested = isRecord(value.data) ? value.data : value;
  const payloadKinds: string[] = [];
  const id = randomUUID();
  const displayName =
    sourceKey === "EAADHAAR" || sourceKey === "AADHAAR"
      ? "Aadhaar"
      : sourceKey.replace(/^DIGILOCKER_/, "").replace(/_/g, " ");

  for (const kind of ["pdf", "image", "xml"] as const) {
    const chars = estimateBase64Chars(nested[kind]);
    if (chars) {
      payloadKinds.push(kind);
      const mimeType =
        kind === "pdf"
          ? "application/pdf"
          : kind === "xml"
            ? "application/xml"
            : "image/jpeg";
      pushSealed(sealed, {
        documentId: id,
        sourceKey,
        kind,
        mimeType,
        fileName: `${displayName}.${kind === "image" ? "jpg" : kind}`,
        base64: nested[kind],
      });
    }
  }

  if (typeof value.documentBase64 === "string" && value.documentBase64) {
    payloadKinds.push("documentBase64");
    pushSealed(sealed, {
      documentId: id,
      sourceKey,
      kind: "documentBase64",
      mimeType: "application/pdf",
      fileName: `${displayName}.pdf`,
      base64: value.documentBase64,
    });
  }

  const itemMessage =
    typeof value.message === "string" && !isRecord(value.data)
      ? value.message
      : typeof nested.message === "string"
        ? nested.message
        : undefined;

  const hasErrorOnly =
    payloadKinds.length === 0 && typeof value.message === "string";

  return {
    id,
    sourceKey,
    name:
      (typeof value.documentName === "string" && value.documentName) ||
      displayName,
    doctype:
      (typeof value.documentType === "string" && value.documentType) ||
      sourceKey,
    issuer:
      (typeof value.documentIssuer === "string" && value.documentIssuer) || "",
    mime: payloadKinds.includes("pdf")
      ? ["application/pdf"]
      : payloadKinds.includes("image")
        ? ["image/jpeg"]
        : [],
    hasFilePayload: payloadKinds.length > 0,
    payloadKinds,
    estimatedEncodedChars: payloadKinds.reduce((sum, kind) => {
      const raw =
        kind === "documentBase64"
          ? value.documentBase64
          : nested[kind];
      return sum + (estimateBase64Chars(raw) ?? 0);
    }, 0),
    itemStatus: typeof value.status === "string" ? value.status : undefined,
    itemMessage: hasErrorOnly ? itemMessage : undefined,
  };
}

export function summarizeUistreamsCallbackData(data: unknown): {
  documents: UistreamsDocumentSummary[];
  sealedFiles: UistreamsSealedFile[];
  dataKeys: string[];
} {
  const sealedFiles: UistreamsSealedFile[] = [];
  const documents: UistreamsDocumentSummary[] = [];
  if (!isRecord(data)) {
    return { documents, sealedFiles, dataKeys: [] };
  }

  const dataKeys = Object.keys(data);
  for (const [key, value] of Object.entries(data)) {
    if (key === "ISSUED_FILES") {
      documents.push(...summarizeIssuedFiles(key, value, sealedFiles));
      continue;
    }
    const summary = summarizeMediaDocument(key, value, sealedFiles);
    if (summary) {
      documents.push(summary);
    }
  }

  return { documents, sealedFiles, dataKeys };
}

export function callbackIdempotencyFingerprint(input: {
  initialDecentroTxnId: string;
  responseKey: string;
  status: string;
  dataKeys: string[];
  documentCount: number;
  sealedEncodedChars: number;
}): string {
  return createHash("sha256")
    .update(
      [
        input.initialDecentroTxnId,
        input.responseKey,
        input.status,
        input.dataKeys.slice().sort().join(","),
        String(input.documentCount),
        String(input.sealedEncodedChars),
      ].join("|"),
    )
    .digest("hex");
}
