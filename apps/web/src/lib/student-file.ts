/** Client-side checks aligned with the FLOW-07 allowlist. Bytes stay out of logs. */

export const STUDENT_DOCUMENT_MAX_BYTES = 10_485_760;

const ALLOWED = new Set(["application/pdf", "image/jpeg", "image/png", "image/jpg"]);

export function validateStudentFile(input: {
  type: string;
  size: number;
}): { ok: true; mimeType: "application/pdf" | "image/jpeg" | "image/png" } | { ok: false; message: string } {
  const type = (input.type || "").split(";")[0].trim().toLowerCase();
  const mimeType = type === "image/jpg" ? "image/jpeg" : type;
  if (!ALLOWED.has(type) && mimeType !== "image/jpeg") {
    return {
      ok: false,
      message: "This file type is not supported. Use PDF, JPG, or PNG.",
    };
  }
  if (!Number.isFinite(input.size) || input.size < 1) {
    return { ok: false, message: "Document bytes are empty." };
  }
  if (input.size > STUDENT_DOCUMENT_MAX_BYTES) {
    return { ok: false, message: "File is too large. Max 10 MB." };
  }
  if (mimeType !== "application/pdf" && mimeType !== "image/jpeg" && mimeType !== "image/png") {
    return {
      ok: false,
      message: "This file type is not supported. Use PDF, JPG, or PNG.",
    };
  }
  return { ok: true, mimeType };
}
