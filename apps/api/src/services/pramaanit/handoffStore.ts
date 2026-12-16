import { randomUUID } from "node:crypto";
import { AppError } from "../../errors.js";
import { getMockIssuedDocument } from "../mock/issuedDocuments.js";
import {
  assertBytesMatchMime,
  assertResourceId,
  assertStudentDocument,
  normalizeMimeType,
} from "./documentRules.js";
import { buildLabelledPdf } from "./mockPdf.js";
import { matchIssuedDocument, type RequirementMatch } from "./requirementMatch.js";

const TTL_MS = 30 * 60 * 1000;
const MAX_ENTRIES = 64;

export type HandoffSource = "mock" | "manual" | "digilocker";

export type HandoffRecord = {
  handoffId: string;
  source: HandoffSource;
  requestId: string;
  requirementId: string;
  documentTypeCode: string;
  requirementName: string;
  issuedName: string;
  issuedDoctype: string;
  fileName: string;
  mimeType: string;
  match: RequirementMatch;
  ready: boolean;
  bytes: Buffer | null;
  createdAt: number;
  expiresAt: number;
};

const handoffs = new Map<string, HandoffRecord>();

export function resetHandoffStoreForTests(): void {
  handoffs.clear();
}

export function createHandoff(input: Record<string, unknown>): HandoffRecord {
  sweep();
  const source = assertSource(input.source);
  const requestId = assertResourceId(String(input.requestId ?? ""), "requestId");
  const requirementId = assertResourceId(
    String(input.requirementId ?? ""),
    "requirementId",
  );
  const documentTypeCode = String(input.documentTypeCode ?? "").trim();
  const requirementName = String(input.requirementName ?? "").trim();
  if (!documentTypeCode || !requirementName) {
    throw new AppError("Missing requirement details", {
      statusCode: 400,
      code: "validation_error",
    });
  }

  let issuedName = String(input.issuedName ?? "").trim();
  let issuedDoctype = String(input.issuedDoctype ?? "").trim();
  let fileName = sanitizeFileName(String(input.fileName ?? ""));
  let mimeType = normalizeMimeType(String(input.mimeType ?? "application/pdf"));
  let bytes: Buffer | null = null;
  let ready = false;

  if (source === "mock") {
    const document = getMockIssuedDocument(String(input.documentId ?? "").trim());
    if (!document) {
      throw new AppError("Mock document not found", {
        statusCode: 404,
        code: "not_found",
      });
    }
    issuedName = document.name;
    issuedDoctype = document.doctype;
    mimeType = normalizeMimeType(document.mime[0] || "application/pdf");
    fileName = fileName || `${document.id}.pdf`;
    const match = matchIssuedDocument({
      documentTypeCode,
      requirementName,
      issuedName,
      issuedDoctype,
    });
    if (match !== "match") {
      throw new AppError(
        "This DigiLocker document does not match the requested requirement and was not attached.",
        { statusCode: 409, code: "document_requirement_mismatch", details: { match } },
      );
    }
    bytes = buildLabelledPdf([
      "MOCK DigiLocker file for local demo.",
      "Not a live issued document and not a Pramaanit submission.",
      document.name,
      `Type: ${document.doctype}`,
      `Requirement: ${requirementName}`,
    ]);
    assertStudentDocument({ mimeType, byteLength: bytes.byteLength });
    assertBytesMatchMime(bytes, mimeType);
    ready = true;
  } else if (source === "digilocker") {
    if (!issuedName || !issuedDoctype) {
      throw new AppError("Missing issued document details", {
        statusCode: 400,
        code: "validation_error",
      });
    }
    const match = matchIssuedDocument({
      documentTypeCode,
      requirementName,
      issuedName,
      issuedDoctype,
    });
    if (match !== "match") {
      throw new AppError(
        "This DigiLocker document does not match the requested requirement and was not attached.",
        { statusCode: 409, code: "document_requirement_mismatch", details: { match } },
      );
    }
    assertStudentDocument({ mimeType, byteLength: 1 });
  } else {
    issuedName = issuedName || fileName || requirementName;
    issuedDoctype = issuedDoctype || documentTypeCode;
    assertStudentDocument({ mimeType, byteLength: 1 });
  }

  const match =
    source === "manual"
      ? "match"
      : matchIssuedDocument({
          documentTypeCode,
          requirementName,
          issuedName,
          issuedDoctype,
        });

  const now = Date.now();
  const record: HandoffRecord = {
    handoffId: randomUUID(),
    source,
    requestId,
    requirementId,
    documentTypeCode,
    requirementName,
    issuedName,
    issuedDoctype,
    fileName: fileName || "document.pdf",
    mimeType,
    match,
    ready,
    bytes,
    createdAt: now,
    expiresAt: now + TTL_MS,
  };
  remember(record);
  return record;
}

export function putHandoffBytes(handoffId: string, bytes: Buffer, mimeType: string): HandoffRecord {
  const record = requireHandoff(handoffId);
  if (record.source === "mock" && record.ready) {
    throw new AppError("Mock handoff already contains the demo file.", {
      statusCode: 409,
      code: "handoff_already_ready",
    });
  }
  const declared = normalizeMimeType(mimeType || record.mimeType);
  if (declared !== record.mimeType) {
    throw new AppError("Uploaded type does not match the prepared document.", {
      statusCode: 400,
      code: "document_type_unsupported",
    });
  }
  assertStudentDocument({ mimeType: declared, byteLength: bytes.byteLength });
  assertBytesMatchMime(bytes, declared);
  record.bytes = Buffer.from(bytes);
  record.ready = true;
  record.expiresAt = Date.now() + TTL_MS;
  return record;
}

export function getHandoff(handoffId: string): HandoffRecord {
  return requireHandoff(handoffId);
}

export function publicHandoff(record: HandoffRecord) {
  return {
    handoffId: record.handoffId,
    source: record.source,
    requestId: record.requestId,
    requirementId: record.requirementId,
    documentTypeCode: record.documentTypeCode,
    requirementName: record.requirementName,
    issuedName: record.issuedName,
    issuedDoctype: record.issuedDoctype,
    fileName: record.fileName,
    mimeType: record.mimeType,
    sizeBytes: record.bytes?.byteLength ?? 0,
    match: record.match,
    ready: record.ready,
    mockFile: record.source === "mock",
    expiresAt: new Date(record.expiresAt).toISOString(),
  };
}

function requireHandoff(handoffId: string): HandoffRecord {
  sweep();
  const id = handoffId.trim();
  const record = handoffs.get(id);
  if (!record || record.expiresAt <= Date.now()) {
    handoffs.delete(id);
    throw new AppError("Retrieved document is no longer available. Choose it again.", {
      statusCode: 404,
      code: "handoff_not_found",
    });
  }
  return record;
}

function remember(record: HandoffRecord): void {
  handoffs.set(record.handoffId, record);
  if (handoffs.size <= MAX_ENTRIES) return;
  const oldest = [...handoffs.values()].sort((a, b) => a.createdAt - b.createdAt)[0];
  if (oldest) handoffs.delete(oldest.handoffId);
}

function sweep(): void {
  const now = Date.now();
  for (const [id, record] of handoffs) {
    if (record.expiresAt <= now) handoffs.delete(id);
  }
}

function assertSource(value: unknown): HandoffSource {
  if (value === "mock" || value === "manual" || value === "digilocker") return value;
  throw new AppError("Invalid document source", {
    statusCode: 400,
    code: "validation_error",
  });
}

function sanitizeFileName(value: string): string {
  const cleaned = value.replace(/[/\\?%*:|"<>]/g, "").replace(/[\u0000-\u001f]/g, "").trim();
  return cleaned.slice(0, 255);
}
