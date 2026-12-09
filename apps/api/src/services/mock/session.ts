import { randomUUID } from "node:crypto";
import { requireExplicitConsent } from "../digilocker/consent.js";

export type MockSessionResult = {
  mode: "mock";
  sessionId: string;
  authorizationUrl: null;
  note: string;
  liveDecentroCallsEnabled: false;
};

/**
 * Independent mock DigiLocker session — not Decentro.
 */
export function createMockSession(input: {
  consent: unknown;
}): MockSessionResult {
  requireExplicitConsent(input.consent);

  return {
    mode: "mock",
    sessionId: `mock-session-${randomUUID()}`,
    authorizationUrl: null,
    note: "MOCK session only. Live DigiLocker authorizationUrl is not generated.",
    liveDecentroCallsEnabled: false,
  };
}
