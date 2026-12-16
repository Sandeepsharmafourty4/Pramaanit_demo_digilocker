export type LiveConfigInput = {
  requestedMode: unknown;
  enabled: boolean;
  baseUrl?: string;
  bearer?: string;
};

export type LiveDecision =
  | { kind: "mock" }
  | { kind: "live"; baseUrl: string; bearer: string }
  | { kind: "error"; statusCode: number; code: string; message: string };

/**
 * Real FLOW-07 calls stay off unless the client asks and the server flag is on.
 * Missing URL or bearer fails closed. The bearer is never copied into the message.
 */
export function decideSubmissionMode(input: LiveConfigInput): LiveDecision {
  if (input.requestedMode !== "live") {
    return { kind: "mock" };
  }
  if (!input.enabled) {
    return {
      kind: "error",
      statusCode: 409,
      code: "pramaanit_live_disabled",
      message:
        "Real Pramaanit document API mode is disabled. The demo uses mock submission. Production integration is not available.",
    };
  }
  const baseUrl = (input.baseUrl || "").trim();
  const bearer = (input.bearer || "").trim();
  if (!baseUrl || !bearer) {
    return {
      kind: "error",
      statusCode: 503,
      code: "pramaanit_credentials_missing",
      message:
        "Real Pramaanit document API mode is enabled but the API base URL or student bearer is not configured on the server.",
    };
  }
  return { kind: "live", baseUrl, bearer };
}
