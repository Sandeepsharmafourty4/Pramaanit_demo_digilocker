import { env } from "../../config/env.js";
import { AppError } from "../../errors.js";
import { logger } from "../../logging.js";

export type DecentroHttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type DecentroRequestOptions = {
  method?: DecentroHttpMethod;
  path: string;
  body?: unknown;
  /**
   * Optional correlation label for logs (never include secrets / PII).
   */
  operation?: string;
};

export type DecentroClientOptions = {
  baseUrl?: string;
  clientId?: string;
  clientSecret?: string;
  /** Injectable for tests — never log credentials. */
  fetchImpl?: typeof fetch;
  /** Override env DECENTRO_MAX_RESPONSE_BYTES (tests). */
  maxResponseBytes?: number;
};

/** Safe upstream response metadata — never includes body text or secrets. */
export type DecentroSafeResponseMeta = {
  upstreamStatus: number;
  contentType: string | null;
  server: string | null;
  contentLengthHeader: string | null;
  bodyByteLength: number;
  bodyEmpty: boolean;
  bodyLooksLikeHtml: boolean;
};

/**
 * Safe subset of Decentro JSON error envelopes for diagnostics.
 * Never includes credentials, tokens, Base64, or nested document/PII objects.
 */
export type DecentroSafeErrorDetails = {
  statusCode: number;
  contentType: string | null;
  server: string | null;
  message?: string;
  responseKey?: string;
  response_key?: string;
  responseCode?: string;
  status?: string;
  /** Top-level string/number/boolean fields only; nested objects omitted. */
  safeTopLevelFields?: Record<string, string | number | boolean | null>;
};

/**
 * Thin HTTP wrapper for Decentro APIs.
 * Auth headers (VERIFIED): client_id, client_secret — server-side only.
 */
export class DecentroClient {
  private readonly baseUrl: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly fetchImpl: typeof fetch;
  private readonly maxResponseBytes: number;

  constructor(options: DecentroClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? env.DECENTRO_BASE_URL;
    this.clientId = options.clientId ?? env.DECENTRO_CLIENT_ID;
    this.clientSecret = options.clientSecret ?? env.DECENTRO_CLIENT_SECRET;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.maxResponseBytes =
      options.maxResponseBytes ?? env.DECENTRO_MAX_RESPONSE_BYTES;
  }

  async request<T = unknown>(options: DecentroRequestOptions): Promise<T> {
    const method = options.method ?? "POST";
    const operation = options.operation ?? "decentro_request";
    const url = new URL(options.path, this.ensureTrailingSlash(this.baseUrl));
    /** Hostname only — never log query, auth headers, or full authorize URLs. */
    const destinationHost = url.host;
    const destinationPath = url.pathname;

    logger.info(
      {
        operation,
        method,
        path: options.path,
        destinationHost,
        destinationPath,
      },
      "decentro_request_start",
    );

    let response: Response;

    try {
      response = await this.fetchImpl(url, {
        method,
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          client_id: this.clientId,
          client_secret: this.clientSecret,
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch (error) {
      logger.warn(
        {
          operation,
          method,
          path: options.path,
          destinationHost,
          destinationPath,
        },
        "decentro_network_error",
      );
      throw new AppError("Failed to reach Decentro API", {
        statusCode: 502,
        code: "decentro_network_error",
        cause: error,
      });
    }

    const upstreamStatus = response.status;
    const contentType = response.headers.get("content-type");
    const server = response.headers.get("server");
    const contentLengthHeader = response.headers.get("content-length");

    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (
        Number.isFinite(contentLength) &&
        contentLength > this.maxResponseBytes
      ) {
        logger.warn(
          {
            operation,
            method,
            path: options.path,
            destinationHost,
            destinationPath,
            statusCode: upstreamStatus,
            contentType,
            maxResponseBytes: this.maxResponseBytes,
          },
          "decentro_response_too_large_header",
        );
        throw new AppError("Decentro API response exceeds configured size limit", {
          statusCode: 413,
          code: "decentro_response_too_large",
          details: { maxResponseBytes: this.maxResponseBytes },
        });
      }
    }

    const rawText = await response.text();
    const bodyByteLength = Buffer.byteLength(rawText, "utf8");
    if (bodyByteLength > this.maxResponseBytes) {
      logger.warn(
        {
          operation,
          method,
          path: options.path,
          destinationHost,
          destinationPath,
          statusCode: upstreamStatus,
          contentType,
          maxResponseBytes: this.maxResponseBytes,
        },
        "decentro_response_too_large_body",
      );
      throw new AppError("Decentro API response exceeds configured size limit", {
        statusCode: 413,
        code: "decentro_response_too_large",
        details: { maxResponseBytes: this.maxResponseBytes },
      });
    }

    const safeMeta: DecentroSafeResponseMeta = {
      upstreamStatus,
      contentType,
      server,
      contentLengthHeader,
      bodyByteLength,
      bodyEmpty: bodyByteLength === 0,
      bodyLooksLikeHtml: looksLikeHtml(rawText),
    };

    const parsed = tryParseJson(rawText);
    if (!parsed.ok) {
      logger.warn(
        {
          operation,
          method,
          path: options.path,
          destinationHost,
          destinationPath,
          ...safeMeta,
        },
        "decentro_invalid_response",
      );

      throw new AppError("Decentro API returned a non-JSON response", {
        statusCode: 502,
        code: "decentro_invalid_response",
        details: { ...safeMeta },
      });
    }

    const payload = parsed.value;

    if (!response.ok) {
      const errorDetails = summarizeDecentroErrorPayload(
        payload,
        safeMeta,
      );
      logger.warn(
        {
          operation,
          method,
          path: options.path,
          destinationHost,
          destinationPath,
          ...errorDetails,
        },
        "decentro_request_failed",
      );

      throw new AppError(
        errorDetails.message
          ? `Decentro API request failed: ${errorDetails.message}`
          : "Decentro API request failed",
        {
          statusCode:
            upstreamStatus >= 400 && upstreamStatus < 600
              ? upstreamStatus
              : 502,
          code: "decentro_api_error",
          details: errorDetails,
        },
      );
    }

    logger.info(
      {
        operation,
        method,
        path: options.path,
        destinationHost,
        destinationPath,
        statusCode: upstreamStatus,
        contentType,
      },
      "decentro_request_success",
    );

    return payload as T;
  }

  private ensureTrailingSlash(value: string): string {
    return value.endsWith("/") ? value : `${value}/`;
  }
}

function looksLikeHtml(rawText: string): boolean {
  const trimmed = rawText.trimStart().slice(0, 64).toLowerCase();
  return (
    trimmed.startsWith("<!doctype html") ||
    trimmed.startsWith("<html") ||
    trimmed.startsWith("<head") ||
    trimmed.startsWith("<body") ||
    trimmed.startsWith("<html ")
  );
}

function tryParseJson(
  rawText: string,
): { ok: true; value: unknown } | { ok: false } {
  if (!rawText) {
    return { ok: true, value: null };
  }

  try {
    return { ok: true, value: JSON.parse(rawText) as unknown };
  } catch {
    return { ok: false };
  }
}

const SENSITIVE_ERROR_FIELD =
  /^(client_secret|client_id|secret|token|password|authorization|aadhaar|uid|pan|base64|file|mobile|email|name|address|dob|gender|data)$/i;

function readStringField(
  record: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * Extract vendor validation fields from error JSON without logging nested
 * document payloads or credential-like keys.
 */
export function summarizeDecentroErrorPayload(
  payload: unknown,
  meta: Pick<
    DecentroSafeResponseMeta,
    "upstreamStatus" | "contentType" | "server"
  >,
): DecentroSafeErrorDetails {
  const details: DecentroSafeErrorDetails = {
    statusCode: meta.upstreamStatus,
    contentType: meta.contentType,
    server: meta.server,
  };

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return details;
  }

  const record = payload as Record<string, unknown>;
  details.message =
    readStringField(record, "message") ||
    readStringField(record, "error") ||
    readStringField(record, "detail");
  details.responseKey = readStringField(record, "responseKey");
  details.response_key = readStringField(record, "response_key");
  details.responseCode = readStringField(record, "responseCode");
  details.status = readStringField(record, "status");

  const safeTopLevelFields: Record<string, string | number | boolean | null> =
    {};
  for (const [key, value] of Object.entries(record)) {
    if (SENSITIVE_ERROR_FIELD.test(key)) {
      continue;
    }
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      // Cap long strings (avoid accidental large dumps).
      if (typeof value === "string" && value.length > 500) {
        safeTopLevelFields[key] = `${value.slice(0, 500)}…`;
      } else {
        safeTopLevelFields[key] = value;
      }
    }
  }
  if (Object.keys(safeTopLevelFields).length > 0) {
    details.safeTopLevelFields = safeTopLevelFields;
  }

  return details;
}

export const decentroClient = new DecentroClient();
