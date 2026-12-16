import type { ServerResponse } from "node:http";
import { AppError } from "../errors.js";
import { logger } from "../logging.js";

export function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: unknown,
): void {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("content-length", Buffer.byteLength(body));
  res.end(body);
}

/**
 * Stream a decoded file to the authenticated client.
 * Never log buffer contents. Filename is sanitized for Content-Disposition.
 */
export function sendBinaryFile(
  res: ServerResponse,
  statusCode: number,
  input: {
    buffer: Buffer;
    mimeType: string;
    fileName: string;
    /** inline keeps a PDF preview in the page. Default remains a download. */
    disposition?: "attachment" | "inline";
  },
): void {
  const safeName = sanitizeDownloadFileName(input.fileName);
  const mimeType = input.mimeType.trim() || "application/octet-stream";
  const disposition = input.disposition === "inline" ? "inline" : "attachment";
  res.statusCode = statusCode;
  res.setHeader("content-type", mimeType);
  res.setHeader("content-length", input.buffer.byteLength);
  res.setHeader(
    "content-disposition",
    `${disposition}; filename="${safeName}"`,
  );
  res.setHeader("cache-control", "no-store");
  res.setHeader("x-content-type-options", "nosniff");
  res.end(input.buffer);
}

/** ASCII-safe attachment filename — strips path separators and control chars. */
export function sanitizeDownloadFileName(raw: string): string {
  const base = raw
    .replace(/[/\\?%*:|"<>]/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
  const cleaned = base.replace(/[^\w.\- ()[\]]+/g, "_").slice(0, 128);
  return cleaned.length > 0 ? cleaned : "document.bin";
}

function safeClientErrorDetails(details: unknown): Record<string, unknown> | undefined {
  if (!details || typeof details !== "object" || Array.isArray(details)) {
    return undefined;
  }
  const source = details as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of [
    "statusCode",
    "responseKey",
    "response_key",
    "responseCode",
    "status",
    "message",
    "contentType",
    "server",
    "operation",
    "field",
    "submissionId",
    "status",
    "match",
  ]) {
    const value = source[key];
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      out[key] = value;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function sendError(res: ServerResponse, err: unknown): void {
  if (err instanceof AppError) {
    const details = safeClientErrorDetails(err.details);
    logger.warn(
      {
        code: err.code,
        statusCode: err.statusCode,
        message: err.message,
        ...(details ?? {}),
      },
      "handled_error",
    );
    sendJson(res, err.statusCode, {
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(details ? { details } : {}),
      },
    });
    return;
  }

  logger.error(
    {
      err:
        err instanceof Error
          ? { name: err.name, message: err.message }
          : { message: "Unknown error" },
    },
    "unhandled_error",
  );

  sendJson(res, 500, {
    success: false,
    error: {
      code: "internal_error",
      message: "An unexpected error occurred",
    },
  });
}
