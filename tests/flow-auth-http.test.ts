import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/app.js";
import {
  clearFlowSessionsForTests,
  markCallbackReceived,
  saveFlowSession,
} from "../apps/api/src/services/digilocker/sessionStore.js";
import { pocAuthHeaders } from "./helpers/pocAuth.js";

async function withServer(
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = createApp();
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe("DigiLocker flow authorization HTTP guards", () => {
  beforeEach(() => {
    clearFlowSessionsForTests();
  });

  it("rejects unauthorized DigiLocker issued-documents", async () => {
    await withServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/digilocker/issued-documents`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          consent: true,
          referenceId: "ref-1",
          initialDecentroTransactionId: "TXN-1",
        }),
      });
      assert.equal(response.status, 401);
    });
  });

  it("rejects issued-documents on explicit path before access-token", async () => {
    await withServer(async (baseUrl) => {
      const session = saveFlowSession({
        initialDecentroTransactionId: "TXN-HTTP-EXP",
        initiateReferenceId: "ref-http-exp",
        abstractAccessToken: false,
      });
      markCallbackReceived(session.pocSessionId);

      const response = await fetch(`${baseUrl}/api/digilocker/issued-documents`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...pocAuthHeaders({
            pocSessionId: session.pocSessionId,
            ownershipToken: session.ownershipToken,
          }),
        },
        body: JSON.stringify({
          consent: true,
          consentPurpose: "for document retrieval poc only",
          referenceId: "ref-http-exp",
          initialDecentroTransactionId: "TXN-HTTP-EXP",
          pocSessionId: session.pocSessionId,
          ownershipToken: session.ownershipToken,
        }),
      });
      assert.equal(response.status, 409);
      const payload = (await response.json()) as { error: { code: string } };
      assert.equal(payload.error.code, "access_token_required");
    });
  });

  it("rejects access-token on abstract path", async () => {
    await withServer(async (baseUrl) => {
      const session = saveFlowSession({
        initialDecentroTransactionId: "TXN-HTTP-ABS",
        initiateReferenceId: "ref-http-abs",
        abstractAccessToken: true,
      });
      markCallbackReceived(session.pocSessionId);

      const response = await fetch(`${baseUrl}/api/digilocker/access-token`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...pocAuthHeaders({
            pocSessionId: session.pocSessionId,
            ownershipToken: session.ownershipToken,
          }),
        },
        body: JSON.stringify({
          consent: true,
          consentPurpose: "for document retrieval poc only",
          referenceId: "ref-http-abs",
          initialDecentroTransactionId: "TXN-HTTP-ABS",
          digilockerCode: "MUST_NOT_BE_AUTO_MAPPED",
          pocSessionId: session.pocSessionId,
          ownershipToken: session.ownershipToken,
        }),
      });
      assert.equal(response.status, 409);
      const payload = (await response.json()) as { error: { code: string } };
      assert.equal(payload.error.code, "access_token_not_required");
    });
  });

  it("rejects ownership mismatch on download", async () => {
    await withServer(async (baseUrl) => {
      const session = saveFlowSession({
        initialDecentroTransactionId: "TXN-HTTP-OWN",
        initiateReferenceId: "ref-http-own",
        abstractAccessToken: true,
      });
      markCallbackReceived(session.pocSessionId);

      const response = await fetch(`${baseUrl}/api/digilocker/download`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...pocAuthHeaders({
            pocSessionId: session.pocSessionId,
            ownershipToken: "wrong-ownership",
          }),
        },
        body: JSON.stringify({
          consent: true,
          consentPurpose: "for document retrieval poc only",
          referenceId: "ref-http-own",
          initialDecentroTransactionId: "TXN-HTTP-OWN",
          fileUrn: "in.gov.uidai-MOCK-URI-0001",
          pocSessionId: session.pocSessionId,
          ownershipToken: "wrong-ownership",
        }),
      });
      assert.equal(response.status, 403);
      const payload = (await response.json()) as { error: { code: string } };
      assert.equal(payload.error.code, "session_ownership_denied");
    });
  });

  it("rejects expired session on issued-documents", async () => {
    await withServer(async (baseUrl) => {
      const createdAt = new Date("2020-01-01T00:00:00.000Z");
      const session = saveFlowSession({
        initialDecentroTransactionId: "TXN-HTTP-EXPIRY",
        initiateReferenceId: "ref-http-expiry",
        abstractAccessToken: true,
        now: createdAt,
      });

      const response = await fetch(`${baseUrl}/api/digilocker/issued-documents`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...pocAuthHeaders({
            pocSessionId: session.pocSessionId,
            ownershipToken: session.ownershipToken,
          }),
        },
        body: JSON.stringify({
          consent: true,
          consentPurpose: "for document retrieval poc only",
          referenceId: "ref-http-expiry",
          initialDecentroTransactionId: "TXN-HTTP-EXPIRY",
          pocSessionId: session.pocSessionId,
          ownershipToken: session.ownershipToken,
        }),
      });
      assert.equal(response.status, 410);
      const payload = (await response.json()) as { error: { code: string } };
      assert.equal(payload.error.code, "session_expired");
    });
  });

  it("abstract ready session still hits live gate on issued-documents", async () => {
    await withServer(async (baseUrl) => {
      const session = saveFlowSession({
        initialDecentroTransactionId: "TXN-HTTP-READY",
        initiateReferenceId: "ref-http-ready",
        abstractAccessToken: true,
      });
      markCallbackReceived(session.pocSessionId);

      const response = await fetch(`${baseUrl}/api/digilocker/issued-documents`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...pocAuthHeaders({
            pocSessionId: session.pocSessionId,
            ownershipToken: session.ownershipToken,
          }),
        },
        body: JSON.stringify({
          consent: true,
          consentPurpose: "for document retrieval poc only",
          referenceId: "ref-http-ready",
          initialDecentroTransactionId: "TXN-HTTP-READY",
          pocSessionId: session.pocSessionId,
          ownershipToken: session.ownershipToken,
        }),
      });
      assert.equal(response.status, 501);
      const payload = (await response.json()) as { error: { code: string } };
      assert.equal(payload.error.code, "decentro_live_calls_disabled");
    });
  });
});
