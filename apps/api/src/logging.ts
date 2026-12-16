import pino from "pino";
import { env } from "./config/env.js";

/**
 * Structured logger configured to avoid accidental secret / PII leakage.
 * Never log Authorization headers, client secrets, tokens, DigiLocker codes,
 * Aadhaar numbers, or document binary/base64 payloads.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  base: {
    service: "digilocker-document-poc",
    env: env.NODE_ENV,
  },
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.client_id",
      "req.headers.client_secret",
      "headers.authorization",
      "headers.client_id",
      "headers.client_secret",
      "client_id",
      "client_secret",
      "clientId",
      "clientSecret",
      "digilocker_code",
      "digilockerCode",
      "code",
      "access_token",
      "accessToken",
      "ownershipToken",
      "file",
      "data.file",
      "req.headers[\"x-poc-ownership-token\"]",
      "headers[\"x-poc-ownership-token\"]",
      "req.headers[\"x-uistreams-callback-secret\"]",
      "headers[\"x-uistreams-callback-secret\"]",
      "headers[\"authorization\"]",
      "*.password",
      "*.secret",
      "*.token",
      "base64",
      "*.base64",
      "bearer",
      "*.bearer",
      "uploadUrl",
      "*.uploadUrl",
      "authorization",
      "*.authorization",
    ],
    remove: true,
  },
});
