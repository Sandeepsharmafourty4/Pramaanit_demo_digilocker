import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/app.js";
import { DecentroClient } from "../apps/api/src/services/decentro/client.js";
import { UISTREAMS_CALLBACK_RESPONSE_KEYS } from "../apps/api/src/services/uistreams/responseKeys.js";
import {
  clearUistreamsFlowSessionsForTests,
  saveUistreamsFlowSession,
} from "../apps/api/src/services/uistreams/sessionStore.js";
import { getUistreamsVendorCallbackPath } from "../apps/api/src/services/uistreams/callbackPath.js";
import {
  resetUistreamsEnabledForTests,
  setUistreamsEnabledForTests,
} from "../apps/api/src/services/uistreams/featureFlag.js";
import { createMockDecentroFetch } from "./helpers/mockDecentroFetch.js";
import { pocAuthHeaders } from "./helpers/pocAuth.js";

/** Resolved at load time from env (may include ingress segment). Never log this. */
const VENDOR_CALLBACK_PATH = getUistreamsVendorCallbackPath();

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
    uistreamsServiceOptions: {
      enforceLiveGate: false,
      enforceUistreamsFlag: false,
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

const successCallback = {
  initialDecentroTxnId: "DEC_UIS_CB_TXN_001",
  status: "SUCCESS",
  message: "All documents have been fetched successfully.",
  responseKey: UISTREAMS_CALLBACK_RESPONSE_KEYS.successDocumentsFetch,
  data: {
    ISSUED_FILES: {
      items: [
        {
          name: "Degree Certificate",
          type: "file",
          mime: ["application/pdf"],
          uri: "in.gov.edu-DEGREE-001",
          doctype: "DEGREE",
          issuer: "University",
        },
      ],
    },
    PAN: {
      documentIssuer: "Income Tax Department",
      documentName: "PAN Verification Record",
      documentType: "PANCR",
      documentBase64: Buffer.from("%PDF-1.4 mock").toString("base64"),
    },
  },
};

describe("Atomic UIStreams callback + status (mock)", () => {
  beforeEach(() => {
    clearUistreamsFlowSessionsForTests();
    resetUistreamsEnabledForTests();
    setUistreamsEnabledForTests(true);
  });

  afterEach(() => {
    resetUistreamsEnabledForTests();
    clearUistreamsFlowSessionsForTests();
  });

  it("accepts public vendor callback and correlates by initialDecentroTxnId", async () => {
    const session = saveUistreamsFlowSession({
      decentroTxnId: successCallback.initialDecentroTxnId,
      referenceId: "ref-uis-cb-1",
      uistream: "DIGILOCKER_DEGREE_CERTIFICATE",
      url: "https://example.invalid/uis",
    });

    await withMockServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}${VENDOR_CALLBACK_PATH}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(successCallback),
        },
      );
      assert.equal(response.status, 200);
      const payload = (await response.json()) as {
        data: {
          acknowledged: boolean;
          duplicate: boolean;
          outcome?: string;
          flow?: unknown;
        };
      };
      assert.equal(payload.data.acknowledged, true);
      assert.equal(payload.data.duplicate, false);
      // Public webhook must not leak session/flow metadata.
      assert.equal(payload.data.outcome, undefined);
      assert.equal(payload.data.flow, undefined);

      const status = await fetch(
        `${baseUrl}/api/digilocker/uistreams/status`,
        {
          method: "GET",
          headers: pocAuthHeaders({
            pocSessionId: session.pocSessionId,
            ownershipToken: session.ownershipToken,
          }),
        },
      );
      assert.equal(status.status, 200);
      const statusPayload = (await status.json()) as {
        data: {
          documents: Array<{ name: string; hasFilePayload?: boolean }>;
          flow: { status: string };
        };
      };
      assert.equal(statusPayload.data.flow.status, "documents_ready");
      assert.ok(
        statusPayload.data.documents.some((d) => d.name.includes("Degree")),
      );
      assert.ok(
        statusPayload.data.documents.some((d) => d.hasFilePayload === true),
      );
    });
  });

  it("is idempotent for duplicate callbacks", async () => {
    saveUistreamsFlowSession({
      decentroTxnId: successCallback.initialDecentroTxnId,
      referenceId: "ref-uis-cb-2",
      uistream: "DIGILOCKER_DEGREE_CERTIFICATE",
      url: "https://example.invalid/uis",
    });

    await withMockServer(async (baseUrl) => {
      const first = await fetch(
        `${baseUrl}${VENDOR_CALLBACK_PATH}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(successCallback),
        },
      );
      assert.equal(first.status, 200);
      const second = await fetch(
        `${baseUrl}${VENDOR_CALLBACK_PATH}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(successCallback),
        },
      );
      assert.equal(second.status, 200);
      const payload = (await second.json()) as {
        data: { duplicate: boolean };
      };
      assert.equal(payload.data.duplicate, true);
    });
  });

  it("maps wallet-empty failure responseKey to failed status", async () => {
    const session = saveUistreamsFlowSession({
      decentroTxnId: "DEC_UIS_CB_FAIL",
      referenceId: "ref-uis-cb-fail",
      uistream: "DIGILOCKER_AADHAAR",
      url: "https://example.invalid/uis",
    });

    await withMockServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}${VENDOR_CALLBACK_PATH}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            initialDecentroTxnId: "DEC_UIS_CB_FAIL",
            status: "FAILURE",
            message: "Wallet empty",
            responseKey:
              UISTREAMS_CALLBACK_RESPONSE_KEYS.errorDigilockerWalletEmpty,
            data: null,
          }),
        },
      );
      assert.equal(response.status, 200);
      const payload = (await response.json()) as {
        data: { acknowledged: boolean; flow?: unknown };
      };
      assert.equal(payload.data.acknowledged, true);
      assert.equal(payload.data.flow, undefined);

      const status = await fetch(`${baseUrl}/api/digilocker/uistreams/status`, {
        method: "GET",
        headers: pocAuthHeaders({
          pocSessionId: session.pocSessionId,
          ownershipToken: session.ownershipToken,
        }),
      });
      assert.equal(status.status, 200);
      const statusPayload = (await status.json()) as {
        data: { flow: { status: string; lastOutcome?: string } };
      };
      assert.equal(statusPayload.data.flow.status, "failed");
      assert.equal(statusPayload.data.flow.lastOutcome, "failed");
    });
  });

  it("rejects unknown transaction callbacks", async () => {
    await withMockServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}${VENDOR_CALLBACK_PATH}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            initialDecentroTxnId: "UNKNOWN_TXN",
            status: "SUCCESS",
            responseKey:
              UISTREAMS_CALLBACK_RESPONSE_KEYS.successDocumentsFetch,
            data: {},
          }),
        },
      );
      assert.equal(response.status, 404);
    });
  });

  it("requires Bearer for owned status", async () => {
    await withMockServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/api/digilocker/uistreams/status`,
      );
      assert.equal(response.status, 401);
    });
  });

  it("rejects status ownership supplied only via query string", async () => {
    const session = saveUistreamsFlowSession({
      decentroTxnId: "DEC_UIS_CB_QUERY",
      referenceId: "ref-uis-cb-query",
      uistream: "DIGILOCKER_AADHAAR",
      url: "https://example.invalid/uis",
    });

    await withMockServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/api/digilocker/uistreams/status?pocSessionId=${encodeURIComponent(session.pocSessionId)}&ownershipToken=${encodeURIComponent(session.ownershipToken)}`,
        {
          method: "GET",
          headers: pocAuthHeaders(),
        },
      );
      assert.equal(response.status, 400);
    });
  });

  it("rejects vendor callbacks while UIStreams feature flag is disabled", async () => {
    setUistreamsEnabledForTests(false);
    saveUistreamsFlowSession({
      decentroTxnId: successCallback.initialDecentroTxnId,
      referenceId: "ref-uis-cb-disabled",
      uistream: "DIGILOCKER_DEGREE_CERTIFICATE",
      url: "https://example.invalid/uis",
    });

    await withMockServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}${VENDOR_CALLBACK_PATH}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(successCallback),
        },
      );
      assert.equal(response.status, 501);
      const payload = (await response.json()) as { error: { code: string } };
      assert.equal(payload.error.code, "uistreams_disabled");
    });
  });

  it("does not register the unauthenticated base callback path when ingress token is configured", async () => {
    if (!VENDOR_CALLBACK_PATH.includes("/callback/")) {
      return; // local env without ingress — skip
    }
    await withMockServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/api/digilocker/uistreams/callback`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(successCallback),
        },
      );
      assert.equal(response.status, 404);
    });
  });

  it("reports callback forge protection mode on health without leaking token", async () => {
    await withMockServer(async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/api/digilocker/uistreams/health`,
      );
      assert.equal(response.status, 200);
      const payload = (await response.json()) as {
        data: {
          vendorCallbackPathTemplate: string;
          vendorCallbackPath?: string;
          callbackForgeProtection: {
            mode: string;
            stagingSafe: boolean;
            note: string;
          };
          auth: { vendorCallbackIngressTokenConfigured: boolean };
        };
      };
      const mode = payload.data.callbackForgeProtection.mode;
      assert.ok(
        ["none", "shared_secret", "ingress_token", "shared_secret+ingress_token"].includes(
          mode,
        ),
      );
      if (mode === "none" || mode === "shared_secret") {
        assert.equal(payload.data.callbackForgeProtection.stagingSafe, false);
      } else {
        assert.equal(payload.data.callbackForgeProtection.stagingSafe, true);
      }
      assert.equal(
        payload.data.auth.vendorCallbackIngressTokenConfigured,
        mode.includes("ingress_token"),
      );
      // Public health must never echo the real ingress token path.
      assert.match(
        payload.data.vendorCallbackPathTemplate,
        /^\/api\/digilocker\/uistreams\/callback/,
      );
      assert.equal(payload.data.vendorCallbackPath, undefined);
      assert.doesNotMatch(
        JSON.stringify(payload),
        /\/api\/digilocker\/uistreams\/callback\/[A-Za-z0-9_-]{20,}/,
      );
    });
  });
});
