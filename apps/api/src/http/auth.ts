import { timingSafeEqual } from "node:crypto";
import { env } from "../config/env.js";
import { AppError } from "../errors.js";
import { isUistreamsVendorCallbackPath } from "../services/uistreams/callbackPath.js";
import type { HttpRequest } from "./types.js";

/**
 * POC API authentication for DigiLocker routes.
 * Uses a local shared secret (not Decentro client_secret).
 * Never log the token value.
 */
export function requirePocApiAuth(req: HttpRequest): void {
  const header = req.headers.authorization;
  if (typeof header !== "string" || !header.startsWith("Bearer ")) {
    throw new AppError("Authentication required", {
      statusCode: 401,
      code: "unauthorized",
    });
  }

  const presented = header.slice("Bearer ".length).trim();
  if (!presented || !tokensMatch(presented, env.POC_API_ACCESS_TOKEN)) {
    throw new AppError("Invalid credentials", {
      statusCode: 401,
      code: "unauthorized",
    });
  }
}

function tokensMatch(presented: string, expected: string): boolean {
  const a = Buffer.from(presented, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.byteLength !== b.byteLength) {
    return false;
  }
  return timingSafeEqual(a, b);
}

/** DigiLocker routes that stay public (status only / vendor webhook; no secrets). */
export function isPublicDigilockerPath(urlPath: string): boolean {
  return (
    urlPath === "/api/digilocker/health" ||
    urlPath === "/api/digilocker/uistreams/health" ||
    isUistreamsVendorCallbackPath(urlPath)
  );
}

export function requiresDigilockerAuth(urlPath: string): boolean {
  return urlPath.startsWith("/api/digilocker/") && !isPublicDigilockerPath(urlPath);
}
