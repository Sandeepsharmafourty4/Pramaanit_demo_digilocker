import type { IncomingMessage } from "node:http";
import { AppError } from "../errors.js";

const DEFAULT_MAX_BYTES = 1024 * 1024;

export async function readRawBody(
  req: IncomingMessage,
  maxBytes: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) {
      throw new AppError("File is too large. Max 10 MB.", {
        statusCode: 400,
        code: "document_too_large",
      });
    }
    chunks.push(buf);
  }
  return chunks.length === 0 ? Buffer.alloc(0) : Buffer.concat(chunks);
}

export async function readJsonBody(
  req: IncomingMessage,
  maxBytes = DEFAULT_MAX_BYTES,
): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) {
      throw new AppError("Request body too large", {
        statusCode: 413,
        code: "request_body_too_large",
      });
    }
    chunks.push(buf);
  }

  if (chunks.length === 0) {
    return null;
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new AppError("Invalid JSON request body", {
      statusCode: 400,
      code: "invalid_json",
    });
  }
}
