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
