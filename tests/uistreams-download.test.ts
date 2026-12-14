import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/app.js";
import { DecentroClient } from "../apps/api/src/services/decentro/client.js";
import { getUistreamsVendorCallbackPath } from "../apps/api/src/services/uistreams/callbackPath.js";
import {
  resetUistreamsEnabledForTests,
  setUistreamsEnabledForTests,
} from "../apps/api/src/services/uistreams/featureFlag.js";
import { UISTREAMS_CALLBACK_RESPONSE_KEYS } from "../apps/api/src/services/uistreams/responseKeys.js";
import {
  clearUistreamsFlowSessionsForTests,
  saveUistreamsFlowSession,
} from "../apps/api/src/services/uistreams/sessionStore.js";
import { sanitizeDownloadFileName } from "../apps/api/src/http/response.js";
import { createMockDecentroFetch } from "./helpers/mockDecentroFetch.js";
import { pocAuthHeaders } from "./helpers/pocAuth.js";

const VENDOR_CALLBACK_PATH = getUistreamsVendorCallbackPath();

const PDF_BYTES = Buffer.from(
  "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n",
  "utf8",
);

const aadhaarCallback = {
  initialDecentroTxnId: "DEC_UIS_DL_TXN_001",
  status: "SUCCESS",
  message: "All documents have been fetched successfully.",
  responseKey: UISTREAMS_CALLBACK_RESPONSE_KEYS.successDocumentsFetch,
  data: {
    EAADHAAR: {
      documentName: "Aadhaar",
      documentType: "ADHAR",
      documentIssuer: "UIDAI",
      data: {
        pdf: PDF_BYTES.toString("base64"),
      },
    },
  },
};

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

describe("UIStreams authenticated PDF download", () => {
  beforeEach(() => {
    clearUistreamsFlowSessionsForTests();
    resetUistreamsEnabledForTests();
    setUistreamsEnabledForTests(true);
  });

  afterEach(() => {
    resetUistreamsEnabledForTests();
    clearUistreamsFlowSessionsForTests();
  });

  it("sanitizes Content-Disposition filenames", () => {
    assert.equal(sanitizeDownloadFileName("Aadhaar.pdf"), "Aadhaar.pdf");
    assert.equal(
      sanitizeDownloadFileName("../../etc/passwd"),
      "....etcpasswd",
    );
    assert.ok(!sanitizeDownloadFileName('a"b.pdf').includes('"'));
  });

  it("returns application/pdf bytes with safe disposition (no Base64/JSON body)", async () => {
    const session = saveUistreamsFlowSession({
      decentroTxnId: aadhaarCallback.initialDecentroTxnId,
      referenceId: "ref-uis-dl-1",
      uistream: "DIGILOCKER_AADHAAR",
      url: "https://example.invalid/uis",
    });

    await withMockServer(async (baseUrl) => {
      const cb = await fetch(`${baseUrl}${VENDOR_CALLBACK_PATH}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(aadhaarCallback),
      });
      assert.equal(cb.status, 200);

      const status = await fetch(`${baseUrl}/api/digilocker/uistreams/status`, {
        method: "GET",
        headers: {
          ...pocAuthHeaders(),
          "x-poc-session-id": session.pocSessionId,
          "x-poc-ownership-token": session.ownershipToken,
        },
      });
      assert.equal(status.status, 200);
      const statusJson = (await status.json()) as {
        data: {
          documents: Array<{
            id: string;
            sourceKey: string;
            hasFilePayload: boolean;
          }>;
        };
      };
      const doc = statusJson.data.documents.find(
        (d) => d.sourceKey === "EAADHAAR",
      );
      assert.ok(doc);
      assert.equal(doc.hasFilePayload, true);

      const download = await fetch(
        `${baseUrl}/api/digilocker/uistreams/download`,
        {
          method: "POST",
          headers: {
            ...pocAuthHeaders(),
            "content-type": "application/json",
            "x-poc-session-id": session.pocSessionId,
            "x-poc-ownership-token": session.ownershipToken,
          },
          body: JSON.stringify({
            consent: true,
            documentId: doc.id,
            kind: "pdf",
          }),
        },
      );

      assert.equal(download.status, 200);
      const contentType = download.headers.get("content-type") || "";
      assert.match(contentType, /application\/pdf/i);
      const disposition = download.headers.get("content-disposition") || "";
      assert.match(disposition, /attachment/i);
      assert.match(disposition, /filename="Aadhaar\.pdf"/i);

      const bytes = Buffer.from(await download.arrayBuffer());
      assert.equal(bytes.byteLength, PDF_BYTES.byteLength);
      assert.ok(bytes.subarray(0, 5).equals(Buffer.from("%PDF-")));

      // Must not be a JSON envelope leaking Base64.
      const asText = bytes.toString("utf8");
      assert.ok(!asText.includes("base64"));
      assert.ok(!asText.includes('"success"'));
    });
  });

  it("rejects download without Bearer / ownership", async () => {
    const session = saveUistreamsFlowSession({
      decentroTxnId: "DEC_UIS_DL_TXN_UNAUTH",
      referenceId: "ref-uis-dl-unauth",
      uistream: "DIGILOCKER_AADHAAR",
      url: "https://example.invalid/uis",
    });

    await withMockServer(async (baseUrl) => {
      const noAuth = await fetch(
        `${baseUrl}/api/digilocker/uistreams/download`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            consent: true,
            documentId: "missing",
            pocSessionId: session.pocSessionId,
            ownershipToken: session.ownershipToken,
          }),
        },
      );
      assert.equal(noAuth.status, 401);

      const badOwnership = await fetch(
        `${baseUrl}/api/digilocker/uistreams/download`,
        {
          method: "POST",
          headers: {
            ...pocAuthHeaders(),
            "content-type": "application/json",
            "x-poc-session-id": session.pocSessionId,
            "x-poc-ownership-token": "wrong-ownership-token-value",
          },
          body: JSON.stringify({
            consent: true,
            documentId: "missing",
          }),
        },
      );
      assert.equal(badOwnership.status, 403);
    });
  });

  it("returns 404 when sealed PDF is not in memory", async () => {
    const session = saveUistreamsFlowSession({
      decentroTxnId: "DEC_UIS_DL_TXN_EMPTY",
      referenceId: "ref-uis-dl-empty",
      uistream: "DIGILOCKER_AADHAAR",
      url: "https://example.invalid/uis",
    });

    await withMockServer(async (baseUrl) => {
      const download = await fetch(
        `${baseUrl}/api/digilocker/uistreams/download`,
        {
          method: "POST",
          headers: {
            ...pocAuthHeaders(),
            "content-type": "application/json",
            "x-poc-session-id": session.pocSessionId,
            "x-poc-ownership-token": session.ownershipToken,
          },
          body: JSON.stringify({
            consent: true,
            documentId: "does-not-exist",
            kind: "pdf",
          }),
        },
      );
      assert.equal(download.status, 404);
      const payload = (await download.json()) as {
        error: { code: string };
      };
      assert.equal(payload.error.code, "document_not_found");
    });
  });
});
