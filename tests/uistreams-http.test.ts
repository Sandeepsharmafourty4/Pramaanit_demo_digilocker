import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/app.js";
import { DecentroClient } from "../apps/api/src/services/decentro/client.js";
import { DECENTRO_UISTREAMS_ENDPOINTS } from "../apps/api/src/services/uistreams/endpoints.js";
import {
  resetUistreamsEnabledForTests,
  setUistreamsEnabledForTests,
} from "../apps/api/src/services/uistreams/featureFlag.js";
import { clearUistreamsFlowSessionsForTests } from "../apps/api/src/services/uistreams/sessionStore.js";
import { mockUistreamsInitiateSuccess } from "./fixtures/decentro-uistreams.js";
import { createMockDecentroFetch } from "./helpers/mockDecentroFetch.js";
import { pocAuthHeaders } from "./helpers/pocAuth.js";

function mockClient() {
  return new DecentroClient({
    baseUrl: "https://in.staging.decentro.tech",
    clientId: "test-client-id",
    clientSecret: "test-client-secret",
    fetchImpl: createMockDecentroFetch({
      [DECENTRO_UISTREAMS_ENDPOINTS.initiate]: () => ({
        status: 200,
        json: mockUistreamsInitiateSuccess,
      }),
    }),
  });
}

async function withMockServer(
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = createApp({
    decentroClient: mockClient(),
    serviceOptions: { enforceLiveGate: false },
    uistreamsServiceOptions: {
      enforceLiveGate: false,
      enforceUistreamsFlag: true,
    },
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

describe("Atomic UIStreams HTTP routes (mock transport)", () => {
  beforeEach(() => {
    clearUistreamsFlowSessionsForTests();
    resetUistreamsEnabledForTests();
  });

  afterEach(() => {
    resetUistreamsEnabledForTests();
    clearUistreamsFlowSessionsForTests();
  });

  it("exposes public UIStreams health without Bearer", async () => {
    // Force disabled so the assertion is independent of local DECENTRO_UISTREAMS_ENABLED.
    setUistreamsEnabledForTests(false);
    await withMockServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/api/digilocker/uistreams/health`,
      );
      assert.equal(response.status, 200);
      const payload = (await response.json()) as {
        success: boolean;
        data: { mode: string; uistreamsEnabled: boolean };
      };
      assert.equal(payload.success, true);
      assert.equal(payload.data.mode, "decentro_uistreams");
      assert.equal(payload.data.uistreamsEnabled, false);
    });
  });

  it("rejects UIStreams session without Bearer", async () => {
    setUistreamsEnabledForTests(true);
    await withMockServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/api/digilocker/uistreams/session`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ consent: true }),
        },
      );
      assert.equal(response.status, 401);
    });
  });

  it("returns 501 when UIStreams flag is disabled", async () => {
    setUistreamsEnabledForTests(false);
    await withMockServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/api/digilocker/uistreams/session`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...pocAuthHeaders(),
          },
          body: JSON.stringify({
            consent: true,
            purpose: "for document retrieval poc only",
            callbackUrl:
              "https://example.invalid/api/digilocker/uistreams/callback",
            redirectUrl: "http://localhost:3001/digilocker/callback",
            uistream: "MOCK_ATOMIC_UISTREAM",
          }),
        },
      );
      assert.equal(response.status, 501);
      const payload = (await response.json()) as { error: { code: string } };
      assert.equal(payload.error.code, "uistreams_disabled");
    });
  });

  it("rejects missing consent", async () => {
    setUistreamsEnabledForTests(true);
    await withMockServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/api/digilocker/uistreams/session`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...pocAuthHeaders(),
          },
          body: JSON.stringify({
            purpose: "for document retrieval poc only",
            callbackUrl:
              "https://example.invalid/api/digilocker/uistreams/callback",
            redirectUrl: "http://localhost:3001/digilocker/callback",
            uistream: "MOCK_ATOMIC_UISTREAM",
          }),
        },
      );
      assert.equal(response.status, 400);
      const payload = (await response.json()) as { error: { code: string } };
      assert.equal(payload.error.code, "consent_required");
    });
  });

  it("initiates UIStreams session and returns data.url with ownership", async () => {
    setUistreamsEnabledForTests(true);
    await withMockServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/api/digilocker/uistreams/session`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...pocAuthHeaders(),
          },
          body: JSON.stringify({
            consent: true,
            purpose: "for document retrieval poc only",
            callbackUrl:
              "https://example.invalid/api/digilocker/uistreams/callback",
            redirectUrl: "http://localhost:3001/digilocker/callback",
            uistream: "MOCK_ATOMIC_UISTREAM",
          }),
        },
      );
      assert.equal(response.status, 200);
      const payload = (await response.json()) as {
        success: boolean;
        data: {
          mode: string;
          url: string;
          decentroTxnId: string;
          referenceId: string;
          pocSessionId: string;
          ownershipToken: string;
          response_key?: string;
          flow: { provider: string };
        };
      };
      assert.equal(payload.success, true);
      assert.equal(payload.data.mode, "uistreams");
      assert.equal(payload.data.url, mockUistreamsInitiateSuccess.data.url);
      assert.equal(
        payload.data.decentroTxnId,
        mockUistreamsInitiateSuccess.decentroTxnId,
      );
      assert.ok(payload.data.referenceId);
      assert.ok(payload.data.pocSessionId);
      assert.ok(payload.data.ownershipToken);
      assert.equal(payload.data.flow.provider, "uistreams");
      assert.equal(
        payload.data.response_key,
        mockUistreamsInitiateSuccess.response_key,
      );
    });
  });

  it("leaves Classic DigiLocker session route working with mock transport", async () => {
    setUistreamsEnabledForTests(true);
    await withMockServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/digilocker/session`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...pocAuthHeaders(),
        },
        body: JSON.stringify({
          consent: true,
          referenceId: "classic-regression-ref",
        }),
      });
      assert.equal(response.status, 200);
      const payload = (await response.json()) as {
        data: { authorizationUrl?: string; mode?: string };
      };
      assert.equal(payload.data.mode, "decentro");
      assert.ok(payload.data.authorizationUrl);
    });
  });
});
