import type { IncomingMessage } from "node:http";
import { requireString } from "./validation.js";

/**
 * Read POC flow ownership from headers (preferred) or body/query.
 * Header values are never logged by the request logger.
 */
export function readFlowOwnership(input: {
  headers: IncomingMessage["headers"];
  body?: Record<string, unknown> | null;
  query?: Record<string, unknown>;
}): { pocSessionId: string; ownershipToken: string } {
  const headerSession = headerValue(input.headers["x-poc-session-id"]);
  const headerOwnership = headerValue(input.headers["x-poc-ownership-token"]);

  const pocSessionId = requireString(
    headerSession ?? input.body?.pocSessionId ?? input.query?.pocSessionId,
    "pocSessionId",
  );
  const ownershipToken = requireString(
    headerOwnership ??
      input.body?.ownershipToken ??
      input.query?.ownershipToken,
    "ownershipToken",
  );

  return { pocSessionId, ownershipToken };
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}
