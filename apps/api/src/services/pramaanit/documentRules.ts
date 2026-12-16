import { AppError } from "../../errors.js";

/** FLOW-07 student upload allowlist (reference contract). */
export const STUDENT_DOCUMENT_MAX_BYTES = 10_485_760;

export const STUDENT_DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
] as const;

const ALLOWED = new Set<string>(STUDENT_DOCUMENT_MIME_TYPES);

export function normalizeMimeType(value: string): string {
  const mime = value.split(";")[0]?.trim().toLowerCase() || "";
  if (mime === "image/jpg") return "image/jpeg";
  return mime;
}

export function assertStudentDocument(input: {
  mimeType: string;
  byteLength: number;
}): string {
  const mime = normalizeMimeType(input.mimeType);
  if (!ALLOWED.has(mime)) {
    throw new AppError(
      "This file type is not supported. Use PDF, JPG, or PNG.",
      { statusCode: 400, code: "document_type_unsupported" },
    );
  }
  if (!Number.isInteger(input.byteLength) || input.byteLength < 1) {
    throw new AppError("Document bytes are empty.", {
      statusCode: 400,
      code: "empty_document",
    });
  }
  if (input.byteLength > STUDENT_DOCUMENT_MAX_BYTES) {
    throw new AppError("File is too large. Max 10 MB.", {
      statusCode: 400,
      code: "document_too_large",
    });
  }
  return mime;
}

export function assertBytesMatchMime(bytes: Buffer, mimeType: string): void {
  const mime = normalizeMimeType(mimeType);
  if (bytes.byteLength < 1) {
    throw new AppError("Document bytes are empty.", {
      statusCode: 400,
      code: "empty_document",
    });
  }
  const ok =
    (mime === "application/pdf" &&
      bytes.subarray(0, 5).toString("utf8") === "%PDF-") ||
    (mime === "image/jpeg" &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff) ||
    (mime === "image/png" &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47);
  if (!ok) {
    throw new AppError(
      "File contents do not match the declared type. Use PDF, JPG, or PNG.",
      { statusCode: 400, code: "document_type_unsupported" },
    );
  }
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

export function assertResourceId(value: string, field: string): string {
  const id = value.trim();
  if (!SAFE_ID.test(id)) {
    throw new AppError(`Invalid ${field}`, {
      statusCode: 400,
      code: "validation_error",
    });
  }
  return id;
}
