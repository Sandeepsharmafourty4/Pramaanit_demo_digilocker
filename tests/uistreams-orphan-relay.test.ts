import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/app.js";
import { DecentroClient } from "../apps/api/src/services/decentro/client.js";
import { UISTREAMS_CALLBACK_RESPONSE_KEYS } from "../apps/api/src/services/uistreams/responseKeys.js";
import {
  clearOrphanCallbacksForTests,
  hasOrphanUistreamsCallback,
  resetOrphanCallbackBufferEnabledForTests,
  setOrphanCallbackBufferEnabledForTests,
} from "../apps/api/src/services/uistreams/orphanCallbackBuffer.js";
import {
  clearUistreamsFlowSessionsForTests,
  getUistreamsFlowSessionByPocId,
  saveUistreamsFlowSession,
} from "../apps/api/src/services/uistreams/sessionStore.js";
import { getUistreamsVendorCallbackPath } from "../apps/api/src/services/uistreams/callbackPath.js";
import { tryPullAndApplyRelayCallback } from "../apps/api/src/services/uistreams/callbackRelay.js";
import {
  resetUistreamsEnabledForTests,
  setUistreamsEnabledForTests,
} from "../apps/api/src/services/uistreams/featureFlag.js";
import { createMockDecentroFetch } from "./helpers/mockDecentroFetch.js";
import { pocAuthHeaders } from "./helpers/pocAuth.js";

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
  initialDecentroTxnId: "DEC_ORPHAN_RELAY_TXN_001",
  status: "SUCCESS",
  message: "All documents have been fetched successfully.",
  responseKey: UISTREAMS_CALLBACK_RESPONSE_KEYS.successDocumentsFetch,
  data: {
    EAADHAAR: {
      documentName: "Aadhaar",
      documentType: "ADHAR",
      documentIssuer: "UIDAI",
      data: {
        pdf: Buffer.from("%PDF-1.4 orphan-relay").toString("base64"),
      },
    },
  },
};

describe("UIStreams orphan callback buffer + relay claim", () => {
  beforeEach(() => {
    clearUistreamsFlowSessionsForTests();
    clearOrphanCallbacksForTests();
    resetUistreamsEnabledForTests();
    setUistreamsEnabledForTests(true);
    setOrphanCallbackBufferEnabledForTests(true);
  });

  afterEach(() => {
    resetUistreamsEnabledForTests();
    resetOrphanCallbackBufferEnabledForTests();
    clearUistreamsFlowSessionsForTests();
    clearOrphanCallbacksForTests();
    delete process.env.DIGILOCKER_UISTREAMS_CALLBACK_RELAY_ORIGIN;
  });

  it("buffers vendor callback when no in-process session exists", async () => {
    await withMockServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}${VENDOR_CALLBACK_PATH}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(successCallback),
      });
      assert.equal(response.status, 200);
      const payload = (await response.json()) as {
        data: { acknowledged: boolean; buffered?: boolean };
      };
      assert.equal(payload.data.acknowledged, true);
      assert.equal(payload.data.buffered, true);
      assert.equal(
        hasOrphanUistreamsCallback(successCallback.initialDecentroTxnId),
        true,
      );

      const claim = await fetch(
        `${baseUrl}/api/digilocker/uistreams/relay/claim`,
        {
          method: "POST",
          headers: {
            ...pocAuthHeaders(),
            "content-type": "application/json",
          },
          body: JSON.stringify({
            initialDecentroTxnId: successCallback.initialDecentroTxnId,
          }),
        },
      );
      assert.equal(claim.status, 200);
      const claimed = (await claim.json()) as {
        data: { claimed: boolean; payload: { responseKey: string } };
      };
      assert.equal(claimed.data.claimed, true);
      assert.equal(
        claimed.data.payload.responseKey,
        successCallback.responseKey,
      );
      assert.equal(
        hasOrphanUistreamsCallback(successCallback.initialDecentroTxnId),
        false,
      );
    });
  });

  it("returns 404 when session missing and orphan buffer is disabled", async () => {
    setOrphanCallbackBufferEnabledForTests(false);
    await withMockServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}${VENDOR_CALLBACK_PATH}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(successCallback),
      });
      assert.equal(response.status, 404);
      const payload = (await response.json()) as {
        error: { code: string };
      };
      assert.equal(payload.error.code, "session_not_found");
    });
  });

  it("status relay pull applies buffered callback into the initiate-host session", async () => {
    await withMockServer(async (relayBase) => {
      // Webhook arrives on public host first (no session in that topology).
      // Same Node process shares Maps — create the initiate session only AFTER buffer.
      const post = await fetch(`${relayBase}${VENDOR_CALLBACK_PATH}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(successCallback),
      });
      assert.equal(post.status, 200);
      assert.equal(
        hasOrphanUistreamsCallback(successCallback.initialDecentroTxnId),
        true,
      );

      const session = saveUistreamsFlowSession({
        decentroTxnId: successCallback.initialDecentroTxnId,
        referenceId: "ref-orphan-relay-1",
        uistream: "DIGILOCKER_AADHAAR",
        url: "https://example.invalid/uis",
      });
      assert.equal(session.status, "initiated");
      assert.equal(session.documents.length, 0);

      process.env.DIGILOCKER_UISTREAMS_CALLBACK_RELAY_ORIGIN = relayBase;

      const result = await tryPullAndApplyRelayCallback({
        pocSessionId: session.pocSessionId,
        ownershipToken: session.ownershipToken,
        fetchImpl: fetch,
      });

      assert.equal(result.attempted, true);
      assert.equal(result.claimed, true);
      if (result.attempted && result.claimed) {
        assert.equal(result.session.status, "documents_ready");
        assert.ok(result.session.documents.length > 0);
      }

      const stored = getUistreamsFlowSessionByPocId(session.pocSessionId);
      assert.equal(stored?.status, "documents_ready");
      assert.ok((stored?.documents.length ?? 0) > 0);
      assert.equal(stored?.documents[0]?.sourceKey, "EAADHAAR");
    });
  });
});
