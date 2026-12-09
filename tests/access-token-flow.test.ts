import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/app.js";
import { DecentroClient } from "../apps/api/src/services/decentro/client.js";
import { AccessTokenService } from "../apps/api/src/services/digilocker/access-token.js";
import { AuthCallbackService } from "../apps/api/src/services/digilocker/auth-callback.js";
import { authorizeDigilockerFlow } from "../apps/api/src/services/digilocker/authorizeFlow.js";
import {
  resetCallbackCodeQueryParamForTests,
  setCallbackCodeQueryParamForTests,
} from "../apps/api/src/services/digilocker/callbackMapping.js";
import { AppError } from "../apps/api/src/errors.js";
import {
  clearFlowSessionsForTests,
  getFlowSessionByPocId,
  markCallbackReceived,
  saveFlowSession,
} from "../apps/api/src/services/digilocker/sessionStore.js";
import { createMockDecentroFetch } from "./helpers/mockDecentroFetch.js";
import { pocAuthHeaders } from "./helpers/pocAuth.js";

const testOpts = { enforceLiveGate: false as const };

function mockClient() {
  return new DecentroClient({
    baseUrl: "https://in.staging.decentro.tech",
    clientId: "test-client-id",
    clientSecret: "test-client-secret",
    fetchImpl: createMockDecentroFetch(),
  });
}

async function withMockServer(
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = createApp({
    decentroClient: mockClient(),
    serviceOptions: testOpts,
  });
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

describe("Task 6 access-token UI/API wiring (mock transport)", () => {
  beforeEach(() => {
    clearFlowSessionsForTests();
    resetCallbackCodeQueryParamForTests();
  });

  afterEach(() => {
    resetCallbackCodeQueryParamForTests();
    clearFlowSessionsForTests();
  });

  it("rejects access-token without sealed or body digilocker code", async () => {
    await withMockServer(async (baseUrl) => {
      const session = saveFlowSession({
        initialDecentroTransactionId: "TXN-AT-NOCODE",
        initiateReferenceId: "ref-at-nocode",
        abstractAccessToken: false,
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
          referenceId: "ref-at-nocode",
          initialDecentroTransactionId: "TXN-AT-NOCODE",
          pocSessionId: session.pocSessionId,
          ownershipToken: session.ownershipToken,
        }),
      });
      assert.equal(response.status, 400);
      const payload = (await response.json()) as { error: { code: string } };
      assert.equal(payload.error.code, "digilocker_code_unavailable");
    });
  });

  it("exchanges using sealed callback code without browser-supplied digilockerCode", async () => {
    setCallbackCodeQueryParamForTests("test_code_param");
    await withMockServer(async (baseUrl) => {
      const session = saveFlowSession({
        initialDecentroTransactionId: "TXN-AT-SEALED",
        initiateReferenceId: "ref-at-sealed",
        abstractAccessToken: false,
      });
      new AuthCallbackService().handle({
        rawQuery: { test_code_param: "SECRET_MUST_NOT_LEAK" },
        pocSessionId: session.pocSessionId,
        ownershipToken: session.ownershipToken,
      });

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
          referenceId: "ref-at-sealed",
          initialDecentroTransactionId: "TXN-AT-SEALED",
          pocSessionId: session.pocSessionId,
          ownershipToken: session.ownershipToken,
        }),
      });
      assert.equal(response.status, 200);
      const payload = (await response.json()) as {
        success: boolean;
        data: {
          status: string;
          responseCode: string;
          responseKey: string;
          note: string;
          flow: { status: string; accessTokenExchanged: boolean };
          access_token?: string;
          digilockerCode?: string;
        };
      };
      assert.equal(payload.success, true);
      assert.equal(payload.data.status, "SUCCESS");
      assert.equal(payload.data.flow.status, "ready");
      assert.equal(payload.data.flow.accessTokenExchanged, true);
      assert.match(payload.data.note, /envelope only/i);
      assert.equal(payload.data.access_token, undefined);
      assert.equal(payload.data.digilockerCode, undefined);
      assert.equal(JSON.stringify(payload).includes("SECRET_MUST_NOT_LEAK"), false);

      const stored = getFlowSessionByPocId(session.pocSessionId);
      assert.equal(stored?.accessTokenExchanged, true);
      assert.equal(stored?.status, "ready");
    });
  });

  it("blocks issued-documents on explicit path until exchange succeeds", () => {
    const session = saveFlowSession({
      initialDecentroTransactionId: "TXN-AT-BLOCK",
      initiateReferenceId: "ref-at-block",
      abstractAccessToken: false,
    });
    markCallbackReceived(session.pocSessionId);
    assert.throws(
      () =>
        authorizeDigilockerFlow({
          operation: "issued_documents",
          pocSessionId: session.pocSessionId,
          ownershipToken: session.ownershipToken,
          initialDecentroTransactionId: "TXN-AT-BLOCK",
          referenceId: "ref-at-block",
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "access_token_required",
    );
  });

  it("does not require access-token on abstract path after callback", async () => {
    const session = saveFlowSession({
      initialDecentroTransactionId: "TXN-AT-ABS",
      initiateReferenceId: "ref-at-abs",
      abstractAccessToken: true,
    });
    markCallbackReceived(session.pocSessionId);
    assert.throws(
      () =>
        authorizeDigilockerFlow({
          operation: "access_token",
          pocSessionId: session.pocSessionId,
          ownershipToken: session.ownershipToken,
          initialDecentroTransactionId: "TXN-AT-ABS",
          referenceId: "ref-at-abs",
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === "access_token_not_required",
    );
    const allowed = authorizeDigilockerFlow({
      operation: "issued_documents",
      pocSessionId: session.pocSessionId,
      ownershipToken: session.ownershipToken,
      initialDecentroTransactionId: "TXN-AT-ABS",
      referenceId: "ref-at-abs",
    });
    assert.equal(allowed.status, "ready");
    assert.equal(allowed.accessTokenExchanged, false);
  });

  it("unit exchange with mock transport stays envelope-only", async () => {
    const svc = new AccessTokenService(mockClient(), testOpts);
    const result = await svc.exchange({
      referenceId: "ref-at-unit",
      initialDecentroTransactionId: "DEC_MOCK_INIT_TXN_001",
      digilockerCode: "MOCK_CODE_NOT_LOGGED",
      consent: true,
    });
    assert.equal(result.status, "SUCCESS");
    assert.equal(
      Object.prototype.hasOwnProperty.call(result, "access_token"),
      false,
    );
  });
});
