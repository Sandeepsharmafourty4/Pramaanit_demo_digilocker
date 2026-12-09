import { env } from "../../apps/api/src/config/env.js";

export function pocAuthHeaders(
  ownership?: { pocSessionId: string; ownershipToken: string },
): Record<string, string> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${env.POC_API_ACCESS_TOKEN}`,
    accept: "application/json",
  };
  if (ownership) {
    headers["x-poc-session-id"] = ownership.pocSessionId;
    headers["x-poc-ownership-token"] = ownership.ownershipToken;
  }
  return headers;
}
